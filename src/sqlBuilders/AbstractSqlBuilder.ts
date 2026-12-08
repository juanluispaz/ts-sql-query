import type { SqlBuildContext } from './SqlBuildContext.js'
import type { SqlBuilder, DeleteData, InsertData, UpdateData, SelectData, QueryColumns, FlatQueryColumns } from './SqlBuilder.js'
import { flattenQueryColumns } from '../tables/queryColumns.js'
import type { AnyTableOrView, TableLike } from '../tables/TableOrViewLike.js'
import type { NSource } from '../vocabulary/sourceName.js'
import { type DBColumn, getColumnOfObject } from '../tables/Column.js'
import { columnPathsOf } from '../tables/columnPaths.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import { newSequenceValueSource } from '../nodes/constants.js'
import { typeClassOf } from '../nodes/dataTypeClassOf.js'
import { isColumn } from '../nodes/nodeQuestions.js'
import { asDBColumnValueSource } from '../nodes/column.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { getValueSourceOfObject } from '../typeSystem/valueSource.js'
import { BooleanConditionType } from '../typeSystem/logical.js'
import { internalDataType } from '../typeSystem/dataTypeRegistry.js'
import { operation1 } from '../nodes/operations.js'
import { classOf, adaptedTypeClassOf, typeAdapterOfValueSource } from '../nodes/adaptedTypeClass.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { AbstractSelectSqlBuilder } from './AbstractSelectSqlBuilder.js'
import { registerRequiredColumnOf, registerTableOrViewOf, type SqlPart } from '../nodes/queryPart.js'
import type { RawFragment } from '../nodes/RawFragment.js'
import { RawFragmentImpl } from '../nodes/RawFragmentImpl.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { impl } from '../nodes/impl.js'
import { nodeOf, type NodeValueSource } from '../nodes/ValueSourceNode.js'
import type { ConnectionConfiguration } from '../queryRunners/QueryRunner.js'

export class AbstractSqlBuilder<CONFIG extends ConnectionConfiguration = ConnectionConfiguration>
    extends AbstractSelectSqlBuilder<CONFIG>
    implements SqlBuilder
{
    protected _appendRawFragment(rawFragment: RawFragment<NSource>, context: SqlBuildContext): string {
        if (!(rawFragment instanceof RawFragmentImpl)) {
            throw new TsSqlProcessingError(
                { reason: 'INVALID_VALUE_TO_SEND_TO_DATABASE', value: rawFragment, typeName: 'rawFragment' },
                'Invalid raw fragment, which only rawFragment of the connection makes: ' + valueForMessage(rawFragment),
            )
        }
        return rawFragment[impl].toSql(this, context, false)
    }
    _appendSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        return value.toSql(this, context, forceTypeCast)
    }
    protected _appendConditionSql(value: SqlPart, context: SqlBuildContext, forceTypeCast: boolean): string {
        return value.toSqlForCondition(this, context, forceTypeCast)
    }
    _buildInsertMultiple(query: InsertData, context: SqlBuildContext): string {
        const multiple = query.multiple
        if (!multiple) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'expecting insert of multiple values' }, 'Expected a multiple insert')
        }
        if (multiple.length <= 0) {
            return ''
        }

        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.table
        this._setSafeTableOrView(context, table)

        let insertQuery = this._buildInsertStart(query, context)

        const shape = query.shape
        let usedColumns: { [name: string]: boolean | undefined } = {}
        let translationToShape: { [columnName: string]: string /* name in shape */ } | undefined
        if (shape) {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const sets = multiple[i]
                const properties = Object.getOwnPropertyNames(sets)
                for (let j = 0, length = properties.length; j < length; j++) {
                    const property = properties[j]!
                    const columnName = shape[property]
                    if (typeof columnName !== 'string') {
                        continue
                    }
                    usedColumns[columnName] = true
                }
            }

            const unorderedUsedColumn = usedColumns
            usedColumns = {}
            translationToShape = {}
            const properties = Object.getOwnPropertyNames(shape)
            for (let i = 0, length = properties.length; i < length; i++) {
                const property = properties[i]!
                const columnName: string = shape[property]!
                const column = getColumnOfObject(table, columnName)
                if (!column) {
                    // A property that isn't a column of the table is skipped: the value object can carry more properties
                    continue
                }
                if (!(columnName in unorderedUsedColumn)) {
                    continue
                }
                usedColumns[columnName] = true
                translationToShape[columnName] = property
            }
        } else {
            for (let i = 0, length = multiple.length; i < length; i++) {
                const sets = multiple[i]
                const properties = Object.getOwnPropertyNames(sets)
                for (let j = 0, length = properties.length; j < length; j++) {
                    const columnName = properties[j]!
                    usedColumns[columnName] = true
                }
            }
        }

        // A column with a sequence set in at least one row is written with the used columns, a row that doesn't set it
        // gets the next value of the sequence there
        let columns = this._appendInsertSequenceColumns(table, usedColumns, false, context)
        for (const columnName in usedColumns) {
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }

            if (columns) {
                columns += ', '
            }
            columns += this._appendRawColumnName(column, context)
        }

        insertQuery += ' (' + columns + ')'
        insertQuery += this._buildInsertOutput(query, context)

        const sequenceValues = this._appendInsertSequenceColumns(table, usedColumns, true, context)
        let multipleValues = ''
        for (let i = 0, length = multiple.length; i < length; i++) {
            let values = sequenceValues

            const sets = multiple[i]!

            for (const columnName in usedColumns) {
                const column = getColumnOfObject(table, columnName)
                if (!column) {
                    continue
                }

                if (values) {
                    values += ', '
                }

                let setPropertyName
                if (translationToShape) {
                    setPropertyName = translationToShape[columnName]!
                } else {
                    setPropertyName = columnName
                }
                const value = sets[setPropertyName]
                const nodeColumn = asDBColumnValueSource(column)
                const sequenceName = nodeColumn[impl].sequenceName
                if (!(setPropertyName in sets) && sequenceName) {
                    values += this._nextSequenceValue(context, sequenceName, classOf(nodeColumn))
                } else {
                    values += this._appendSetValue(setPropertyName, i, column, value, context)
                }
            }

            if (multipleValues) {
                multipleValues += ', (' + values + ')'
            } else {
                multipleValues = '(' + values + ')'
            }
        }

        insertQuery += ' values ' + multipleValues
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    _buildInsertDefaultValues(query: InsertData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.table
        this._setSafeTableOrView(context, table)

        let insertQuery = this._buildInsertStart(query, context)

        const columns = this._appendInsertSequenceColumns(table, undefined, false, context)
        if (columns) {
            insertQuery += ' (' + columns + ')'
        }
        insertQuery += this._buildInsertOutput(query, context)

        const values = this._appendInsertSequenceColumns(table, undefined, true, context)
        if (values) {
            insertQuery += ' values (' + values + ')'
        } else {
            insertQuery += ' default values'
        }
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    _buildInsert(query: InsertData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        this._setSafeTableOrView(context, query.table)

        let insertQuery = this._buildInsertStart(query, context)
        insertQuery += this._buildInsertColumnsAndValues(query, query.sets, undefined, this._columnsOfInsertShape(query), context)
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    protected _buildInsertStart(query: InsertData, context: SqlBuildContext): string {
        const customization = query.customization
        let insertQuery = ''
        if (customization && customization.beforeQuery) {
            insertQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }
        if (this._usesInsertSupportWith()) {
            insertQuery += this._buildWith(query, context)
        }
        return insertQuery + this._buildInsertInto(query, context)
    }
    /** `insert … into <table>`, with the customization after the keyword and what the on conflict writes before `into` */
    protected _buildInsertInto(query: InsertData, context: SqlBuildContext): string {
        const customization = query.customization
        let insertQuery = 'insert '
        if (customization && customization.afterInsertKeyword) {
            insertQuery += this._appendRawFragment(customization.afterInsertKeyword, context) + ' '
        }
        insertQuery += this._buildInsertOnConflictBeforeInto(query, context)
        insertQuery += 'into '
        insertQuery += this._appendTableOrViewName(query.table, context)
        return insertQuery
    }
    protected _buildInsertEnd(query: InsertData, context: SqlBuildContext): string {
        const customization = query.customization
        let insertQuery = this._buildInsertOnConflictBeforeReturning(query, context)
        insertQuery += this._buildInsertReturning(query, context)
        if (customization && customization.afterQuery) {
            insertQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
        }
        return insertQuery
    }
    protected _columnsOfInsertShape(query: InsertData): { [columnName: string]: boolean } | undefined {
        const shape = query.shape
        if (!shape) {
            return undefined
        }
        const columnsInShape: { [columnName: string]: boolean } = {}
        for (const property in shape) {
            const columnName = shape[property]
            if (typeof columnName === 'string') {
                columnsInShape[columnName] = true
            }
        }
        return columnsInShape
    }
    /**
     * The columns with a sequence that an insert doesn't set (it sets the ones in setColumns), separated by commas:
     * their names, or the next values of their sequences when nextValues is true
     */
    private _appendInsertSequenceColumns(
        table: TableLike<NSource>,
        setColumns: { [columnName: string]: unknown } | undefined,
        nextValues: boolean,
        context: SqlBuildContext,
    ): string {
        let result = ''
        const columnPaths = columnPathsOf(table)
        for (let i = 0, length = columnPaths.length; i < length; i++) {
            const columnName = columnPaths[i]!
            if (setColumns && columnName in setColumns) {
                continue
            }
            const column = getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }
            const nodeColumn = asDBColumnValueSource(column)
            const sequenceName = nodeColumn[impl].sequenceName
            if (!sequenceName) {
                continue
            }

            if (result) {
                result += ', '
            }
            if (nextValues) {
                result += this._nextSequenceValue(context, sequenceName, classOf(nodeColumn))
            } else {
                result += this._appendRawColumnName(column, context)
            }
        }
        return result
    }
    /**
     * The columns and the values of the insert of one row, from the `(` of its columns to the `)` of its values: the
     * columns with a sequence it doesn't set come first, with the next value of the sequence; the index of the row is
     * undefined when the insert has only one
     */
    protected _buildInsertColumnsAndValues(
        query: InsertData,
        sets: { [property: string]: unknown },
        rowIndex: number | undefined,
        columnsInShape: { [columnName: string]: boolean } | undefined,
        context: SqlBuildContext,
    ): string {
        const table = query.table
        const shape = query.shape
        const setColumns = columnsInShape || sets
        const properties = Object.getOwnPropertyNames(shape || sets)
        let columns = this._appendInsertSequenceColumns(table, setColumns, false, context)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = getColumnOfObject(table, shape ? shape[property]! : property)
            if (!column || (shape && !(property in sets))) {
                continue
            }
            if (columns) {
                columns += ', '
            }
            columns += this._appendRawColumnName(column, context)
        }

        let result = ' (' + columns + ')'
        result += this._buildInsertOutput(query, context)

        let values = this._appendInsertSequenceColumns(table, setColumns, true, context)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = getColumnOfObject(table, shape ? shape[property]! : property)
            if (!column || (shape && !(property in sets))) {
                continue
            }
            if (values) {
                values += ', '
            }
            values += this._appendSetValue(property, rowIndex, column, sets[property], context)
        }

        result += ' values (' + values + ')'
        return result
    }
    _buildInsertFromSelect(query: InsertData, context: SqlBuildContext): string {
        const from = query.from
        if (!from) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'expecting insert from select' }, 'Expected an insert from a subquery')
        }

        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.table
        const selectColumns = from.columns

        this._setSafeTableOrView(context, table)

        // The sequences are added to the columns of the select while the insert is built, and taken out after
        const addedColumns: string[] = []
        try {
            let insertQuery = this._buildInsertStart(query, context)

            const columnsForInsert: { [name: string]: DBColumn | undefined } = {}

            let columns = ''
            const flatSelectColumns: FlatQueryColumns = {}
            flattenQueryColumns(selectColumns, flatSelectColumns, '')
            const columnNames = columnPathsOf(table)
            for (let i = 0, length = columnNames.length; i < length; i++) {
                const columnName = columnNames[i]!
                if (columnName in flatSelectColumns) {
                    continue
                }
                const column = getColumnOfObject(table, columnName)
                if (!column) {
                    continue
                }
                const nodeColumn = asDBColumnValueSource(column)
                if (!nodeColumn[impl].sequenceName) {
                    continue
                }

                addedColumns.push(columnName)
                columnsForInsert[columnName] = column
                const sequenceValue = newSequenceValueSource(
                    '_nextSequenceValue',
                    nodeColumn[impl].sequenceName,
                    adaptedTypeClassOf(typeClassOf(nodeColumn), typeAdapterOfValueSource(nodeColumn)),
                    'required',
                )
                selectColumns[columnName] = sequenceValue
                flatSelectColumns[columnName] = sequenceValue
            }
            const properties = Object.getOwnPropertyNames(flatSelectColumns)
            for (let i = 0, length = properties.length; i < length; i++) {
                if (columns) {
                    columns += ', '
                }

                const property = properties[i]!
                const column = getColumnOfObject(table, property)
                if (column) {
                    columns += this._appendRawColumnName(column, context)
                    columnsForInsert[property] = column
                } else {
                    throw new TsSqlProcessingError(
                        { reason: 'COLUMN_FOR_INSERT_COMING_FROM_SUBQUERY_NOT_IN_TABLE', column: property },
                        'Unable to find the column "' +
                            property +
                            ' in the table "' +
                            this._getTableOrViewVisibleName(table) +
                            '". The column is not included in the table definition',
                    )
                }
            }

            insertQuery += ' (' + columns + ')'
            insertQuery += this._buildInsertOutput(query, context)
            insertQuery += ' ' + this._buildInsertSelectSource(query, from, columns, context, columnsForInsert)
            insertQuery += this._buildInsertEnd(query, context)

            return insertQuery
        } finally {
            for (let i = 0, length = addedColumns.length; i < length; i++) {
                const columnName = addedColumns[i]!
                delete selectColumns[columnName]
            }

            this._setSafeTableOrView(context, oldSafeTableOrView)
            context.fakeNamesOf = oldFakeNameOf
            this._resetRootQuery(query, context)
        }
    }
    protected _buildInsertOutput(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    protected _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.idColumn
        if (idColumn) {
            this._setContainsInsertReturningClause(context, true)
            return ' returning ' + this._appendSql(nodeOf(idColumn), context, false)
        }

        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        const result = this._buildQueryReturning(query.columns, context, isOutermostQuery)
        this._setContainsInsertReturningClause(context, !!result)
        return result
    }
    protected _buildQueryReturning(queryColumns: QueryColumns | undefined, context: SqlBuildContext, isOutermostQuery: boolean): string {
        if (!queryColumns) {
            if (isOutermostQuery) {
                this._setContainsMutationReturningClause(context, false)
            }
            return ''
        }
        const columns: FlatQueryColumns = {}
        flattenQueryColumns(queryColumns, columns, '')

        let requireComma = false
        let result = ''
        let index = 0
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const columnSql = this._appendColumnValue(columns[property]!, context, isOutermostQuery)
            result += isOutermostQuery ? this._appendResultColumnProjection(columns[property]!, columnSql, context) : columnSql
            if (property) {
                result += ' as ' + (isOutermostQuery ? this._appendResultColumnAlias(index, property, context) : this._appendColumnAlias(property, context))
            }
            index++
            requireComma = true
        }
        if (isOutermostQuery) {
            this._setContainsMutationReturningClause(context, !!result)
        }
        if (!result) {
            return ''
        }
        return ' returning ' + result
    }
    protected _buildInsertSelectSource(
        _query: InsertData,
        from: SelectData,
        _columns: string,
        context: SqlBuildContext,
        columnsForInsert: { [name: string]: DBColumn | undefined },
    ): string {
        return this._buildSelectWithColumnsInfo(from, context, columnsForInsert, false)
    }
    protected _buildInsertOnConflictBeforeInto(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    /** Writes no SQL and pushes no params: it is asked before the clause is written */
    protected _resolveInsertOnConflictUpdateSetColumns(query: InsertData): Array<{ property: string; column: DBColumn; value: unknown }> {
        const result: Array<{ property: string; column: DBColumn; value: unknown }> = []
        const table = query.table
        const shape = query.onConflictUpdateShape
        const sets = query.onConflictUpdateSets
        if (!sets) {
            return result
        }
        const properties = Object.getOwnPropertyNames(shape || sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = getColumnOfObject(table, shape ? shape[property]! : property)
            if (!column || (shape && !(property in sets))) {
                continue
            }
            result.push({ property, column, value: sets[property] })
        }
        return result
    }
    _isInsertOnConflictUpdateSetEmpty(query: InsertData): boolean {
        if (!query.onConflictUpdateSets) {
            return false
        }
        return this._resolveInsertOnConflictUpdateSetColumns(query).length <= 0
    }
    protected _buildInsertOnConflictUpdateSetColumns(query: InsertData, context: SqlBuildContext): string {
        const resolved = this._resolveInsertOnConflictUpdateSetColumns(query)
        let columns = ''
        for (let i = 0, length = resolved.length; i < length; i++) {
            const { property, column, value } = resolved[i]!
            if (columns) {
                columns += ', '
            }
            columns += this._appendColumnNameForUpdate(column, context)
            columns += ' = '
            columns += this._appendSetValue(property, undefined, column, value, context)
        }
        return columns
    }
    protected _buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        if (!query.onConflictDoNothing && !query.onConflictUpdateSets) {
            return ''
        }

        let result = ' on conflict'

        const onConflictOnColumns = query.onConflictOnColumns
        if (onConflictOnColumns) {
            result += ' ('
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                if (i > 0) {
                    result += ', '
                }
                const column = onConflictOnColumns[i]!
                result += this._appendSql(nodeOf(column), context, false)
            }
            result += ')'
            const where = query.onConflictOnColumnsWhere
            if (where) {
                result += ' where '
                result += this._appendConditionSql(where, context, false)
            }
        }

        const constraint = query.onConflictOnConstraint
        if (constraint) {
            // A constraint name is an identifier: a parameter there is a syntax error
            result += ' on constraint '
            result += this._appendRawFragment(constraint, context)
        }

        if (query.onConflictDoNothing) {
            result += ' do nothing'
        }

        const oldSafeTableOrView = context.safeTableOrView
        this._setSafeTableOrView(context, undefined)
        const columns = this._buildInsertOnConflictUpdateSetColumns(query, context)
        if (query.onConflictUpdateSets) {
            if (!columns) {
                // See README.md, "Insert"
                result += ' do nothing'
            } else {
                result += ' do update set ' + columns
                const where = query.onConflictUpdateWhere
                if (where) {
                    result += ' where '
                    result += this._appendConditionSql(where, context, false)
                }
            }
        }

        this._setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    _nextSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return "nextval('" + sequenceName + "')"
    }
    _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        return "currval('" + sequenceName + "')"
    }
    _buildUpdate(query: UpdateData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf

        const table = query.table
        const sets = query.sets
        const customization = query.customization

        if (query.froms || query.joins) {
            this._setSafeTableOrView(context, undefined)
        } else {
            this._setSafeTableOrView(context, table)
        }

        const oldValues = query.oldValues
        const requiredTables = this._extractAdditionalRequiredTablesForUpdate(query, context)
        const requiredColumns = this._extractAdditionalRequiredColumnsForUpdate(query, requiredTables, context)
        context.fakeNamesOf = requiredTables

        let updateQuery = ''

        if (customization && customization.beforeQuery) {
            updateQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }
        updateQuery += this._buildWith(query, context)
        updateQuery += 'update '

        if (customization && customization.afterUpdateKeyword) {
            updateQuery += this._appendRawFragment(customization.afterUpdateKeyword, context) + ' '
        }

        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        if (this._usesUpdateOldValueInFrom() && query.oldValues) {
            context.forceAliasFor = query.table
            context.forceAliasAs = this._updateNewAlias()
        }
        updateQuery += this._appendTableOrViewName(table, context)
        updateQuery += this._buildAfterUpdateTable(query, context)

        const shape = query.shape
        let columns = ''
        let updatePrimaryKey = false
        const orderedProperties = this._updateSetPropertiesInOrder(query, context)
        const properties = orderedProperties || Object.getOwnPropertyNames(shape || sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            let column
            if (shape) {
                const shapePropertyValue = shape[property]!
                if (typeof shapePropertyValue === 'string') {
                    column = getColumnOfObject(table, shapePropertyValue)
                    if (!column) {
                        throw new TsSqlProcessingError(
                            { reason: 'MAPPED_SHAPED_COLUMN_NOT_IN_TABLE', shapeProperty: property, mappedTo: shapePropertyValue },
                            'Unable to find the column "' + shapePropertyValue + '" in the table indicated in the provided shape property "' + property + '"',
                        )
                    }
                } else {
                    column = shapePropertyValue
                }
                if (!isColumn(column) || !(property in sets)) {
                    continue
                }
            } else {
                column = getColumnOfObject(table, property)
                if (!column) {
                    continue
                }
            }

            const nodeColumn = asDBColumnValueSource(column)
            updatePrimaryKey = updatePrimaryKey || nodeColumn[impl].isPrimaryKey

            if (columns) {
                columns += ', '
            }
            columns += this._appendColumnNameForUpdate(column, context)
            columns += ' = '
            columns += this._appendSetValue(property, undefined, column, sets[property], context)
        }
        if (context.updateOldRowColumns) {
            // Only the values of the set read the row before the update
            context.updateOldRowColumns = undefined
        }
        updateQuery += ' set ' + columns

        updateQuery += this._buildUpdateOutput(query, context)
        updateQuery += this._buildUpdateFrom(query, updatePrimaryKey, requiredTables, requiredColumns, context)

        if (oldValues && this._usesUpdateOldValueInFrom()) {
            let where: NodeValueSource | undefined
            const properties = columnPathsOf(table)
            for (let i = 0, length = properties.length; i < length; i++) {
                const property = properties[i]!
                const column = getColumnOfObject(table, property)
                if (!column) {
                    continue
                }
                const nodeColumn = asDBColumnValueSource(column)
                if (!nodeColumn[impl].isPrimaryKey) {
                    continue
                }
                const oldColumn = getValueSourceOfObject(oldValues, property)
                if (!oldColumn) {
                    throw new TsSqlProcessingError(
                        { reason: 'INTERNAL', internalErrorType: 'incomplete old value query' },
                        'The column ' + property + ' is missing from the old values table',
                    )
                }
                const condition = operation1(column, '_equals', oldColumn, internalDataType('condition'))
                where = where ? operation1(where, '_and', condition, BooleanConditionType) : condition
            }
            if (!where) {
                throw new TsSqlProcessingError({ reason: 'NO_PRIMARY_KEY_FOUND' }, 'No primary key found')
            }

            const oldForceAliasFor = context.forceAliasFor
            const oldForceAliasAs = context.forceAliasAs

            context.forceAliasFor = table
            context.forceAliasAs = this._updateNewAlias()
            const whereCondition = this._appendConditionSql(where[impl], context, false)
            if (whereCondition) {
                updateQuery += ' where ' + whereCondition
            } else if (!query.allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where generated for link with the update old values')
            }
            context.forceAliasFor = oldForceAliasFor
            context.forceAliasAs = oldForceAliasAs
        } else if (query.where) {
            const whereCondition = this._appendConditionSql(query.where, context, false)
            if (whereCondition) {
                updateQuery += ' where ' + whereCondition
            } else if (!query.allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
            }
        } else if (!query.allowNoWhere) {
            throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
        }

        updateQuery += this._buildUpdateReturning(query, context)

        if (customization && customization.afterQuery) {
            updateQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
        }

        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs
        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return updateQuery
    }
    /**
     * Undefined writes the assignments in the order given: every database but MySQL and MariaDB computes all of them with
     * the row before the update (README.md, "Update")
     */
    protected _updateSetPropertiesInOrder(_query: UpdateData, _context: SqlBuildContext): string[] | undefined {
        return undefined
    }
    private _extractAdditionalRequiredTablesForUpdate(query: UpdateData, _context: SqlBuildContext): Set<AnyTableOrView> | undefined {
        if (!this._usesUpdateOldValueInFrom() || !query.oldValues) {
            return undefined
        }
        const froms = query.froms
        const joins = query.joins
        if ((!froms || froms.length <= 0) && (!joins || joins.length <= 0)) {
            return undefined
        }

        const result = new Set<AnyTableOrView>()

        const sets = query.sets
        for (const property in sets) {
            registerTableOrViewOf(sets[property], this.discovery, result)
        }

        const columns = query.columns
        if (columns) {
            // Flatten first: a table referenced only through a nested object of the projection is found too
            const flatColumns: FlatQueryColumns = {}
            flattenQueryColumns(columns, flatColumns, '')
            for (const property in flatColumns) {
                registerTableOrViewOf(flatColumns[property], this.discovery, result)
            }
        }

        result.delete(query.table)
        result.delete(query.oldValues)
        if (result.size <= 0) {
            return undefined
        }
        return result
    }
    private _extractAdditionalRequiredColumnsForUpdate(
        query: UpdateData,
        requiredTables: Set<AnyTableOrView> | undefined,
        _context: SqlBuildContext,
    ): Set<DBColumn> | undefined {
        if (!requiredTables) {
            return undefined
        }

        const result = new Set<DBColumn>()

        const sets = query.sets
        for (const property in sets) {
            registerRequiredColumnOf(sets[property], this.discovery, result, requiredTables)
        }

        const columns = query.columns
        if (columns) {
            // Flatten first: a column of another table in a nested object of the projection goes into the `_old_` subquery too
            const flatColumns: FlatQueryColumns = {}
            flattenQueryColumns(columns, flatColumns, '')
            for (const property in flatColumns) {
                registerRequiredColumnOf(flatColumns[property], this.discovery, result, requiredTables)
            }
        }

        if (result.size <= 0) {
            return undefined
        }
        return result
    }
    protected _updateNewAlias(): string {
        return '_new_'
    }
    protected _usesUpdateOldValueInFrom(): boolean {
        return true
    }
    protected _appendColumnNameForUpdate(column: DBColumn, _context: SqlBuildContext) {
        const nodeColumn = asDBColumnValueSource(column)
        return this._escapedColumnName(nodeColumn)
    }
    protected _appendUpdateOldValueForUpdate(
        query: UpdateData,
        updatePrimaryKey: boolean,
        _requiredTables: Set<AnyTableOrView> | undefined,
        _context: SqlBuildContext,
    ) {
        const oldValues = query.oldValues
        if (!oldValues) {
            return ''
        }
        const oldValuesImpl = tableOrViewImplOf(oldValues)
        if (!oldValuesImpl.as) {
            throw new TsSqlProcessingError(
                { reason: 'INTERNAL', internalErrorType: 'incomplete old value query' },
                'No alias found for the old values to define the locking strategy',
            )
        }
        let result
        if (updatePrimaryKey) {
            result = ' for update of ' + this._escape(oldValuesImpl.as, true)
        } else {
            result = ' for no key update of ' + this._escape(oldValuesImpl.as, true)
        }
        return result
    }
    protected _buildAfterUpdateTable(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    protected _buildUpdateFrom(
        query: UpdateData,
        updatePrimaryKey: boolean,
        requiredTables: Set<AnyTableOrView> | undefined,
        requiredColumns: Set<DBColumn> | undefined,
        context: SqlBuildContext,
    ): string {
        if (!this._usesUpdateOldValueInFrom()) {
            const from = this._buildFromJoins(query.froms, query.joins, undefined, context)
            if (from) {
                return ' from ' + from
            }
            return ''
        }
        const oldValues = query.oldValues
        if (!oldValues) {
            const from = this._buildFromJoins(query.froms, query.joins, undefined, context)
            if (from) {
                return ' from ' + from
            }
            return ''
        }

        let from = ' from '

        const oldValuesImpl = tableOrViewImplOf(oldValues)
        if (!oldValuesImpl.as) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'incomplete old value query' }, 'No alias found for the old values')
        }

        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        context.forceAliasFor = query.table
        context.forceAliasAs = oldValuesImpl.as

        from += '(select ' + this._escape(oldValuesImpl.as, true) + '.*'

        if (requiredColumns) {
            const additionalColumns = Array.from(requiredColumns).sort((c1, c2) => {
                const c1Private = asDBColumnValueSource(c1)
                const c2Private = asDBColumnValueSource(c2)
                const t1 = c1Private[impl].tableOrView
                const t2 = c2Private[impl].tableOrView
                const t1Impl = tableOrViewImplOf(t1)
                const t1Name = t1Impl.as || this._tableOrViewName(t1Impl, context)
                const t2Impl = tableOrViewImplOf(t2)
                const t2Name = t2Impl.as || this._tableOrViewName(t2Impl, context)

                if (t1Name > t2Name) {
                    return 1
                }
                if (t1Name < t2Name) {
                    return -1
                }
                if (c1Private[impl].name > c2Private[impl].name) {
                    return 1
                }
                if (c1Private[impl].name < c2Private[impl].name) {
                    return -1
                }
                return 0
            })

            for (let i = 0, length = additionalColumns.length; i < length; i++) {
                const column = additionalColumns[i]!
                from += ', '
                from += this._appendSql(nodeOf(column), context, false)
                from += ' as '

                const nodeColumn = asDBColumnValueSource(column)
                const tableOrViewImpl = tableOrViewImplOf(nodeColumn[impl].tableOrView)
                if (tableOrViewImpl.as) {
                    from += this._escape(this._identifierWithoutQuotes(tableOrViewImpl.as + '__' + nodeColumn[impl].name), true)
                } else {
                    from += this._escape(this._identifierWithoutQuotes(this._tableOrViewName(tableOrViewImpl, context) + '__' + nodeColumn[impl].name), true)
                }
            }
        }

        from += ' from '
        from += this._appendTableOrViewName(oldValues, context)

        const innerFrom = this._buildFromJoins(query.froms, query.joins, undefined, context)
        if (innerFrom) {
            from = from + ', ' + innerFrom
        }

        if (query.where) {
            const whereCondition = this._appendConditionSql(query.where, context, false)
            if (whereCondition) {
                from += ' where ' + whereCondition
            } else if (!query.allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
            }
        } else if (!query.allowNoWhere) {
            throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
        }

        from += this._appendUpdateOldValueForUpdate(query, updatePrimaryKey, requiredTables, context)
        from += ')'

        if (this._supportTableAliasWithAs()) {
            from += ' as '
        } else {
            from += ' '
        }

        from += this._escape(oldValuesImpl.as, true)

        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs
        context.fakeNamesOf = oldFakeNameOf
        return from
    }
    protected _buildUpdateOutput(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    protected _buildUpdateReturning(query: UpdateData, context: SqlBuildContext): string {
        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        return this._buildQueryReturning(query.columns, context, isOutermostQuery)
    }
    _buildDelete(query: DeleteData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        const oldSafeTableOrView = context.safeTableOrView

        const table = query.table
        const customization = query.customization

        if (query.using || query.joins) {
            this._setSafeTableOrView(context, undefined)
        } else {
            this._setSafeTableOrView(context, table)
        }

        let deleteQuery = ''
        if (customization && customization.beforeQuery) {
            deleteQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }

        deleteQuery += this._buildWith(query, context)
        deleteQuery += 'delete '

        if (customization && customization.afterDeleteKeyword) {
            deleteQuery += this._appendRawFragment(customization.afterDeleteKeyword, context) + ' '
        }

        deleteQuery += 'from '
        deleteQuery += this._appendTableOrViewName(table, context)

        deleteQuery += this._buildDeleteOutput(query, context)
        deleteQuery += this._buildDeleteUsing(query, context)

        if (query.where) {
            const whereCondition = this._appendConditionSql(query.where, context, false)
            if (whereCondition) {
                deleteQuery += ' where ' + whereCondition
            } else if (!query.allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the delete operation')
            }
        } else if (!query.allowNoWhere) {
            throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the delete operation')
        }

        deleteQuery += this._buildDeleteReturning(query, context)

        if (customization && customization.afterQuery) {
            deleteQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
        }

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return deleteQuery
    }
    protected _buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        const result = this._buildFromJoins(query.using, query.joins, undefined, context)
        if (result) {
            return ' using ' + result
        }
        return ''
    }
    protected _buildDeleteOutput(_query: DeleteData, _context: SqlBuildContext): string {
        return ''
    }
    protected _buildDeleteReturning(query: DeleteData, context: SqlBuildContext): string {
        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        return this._buildQueryReturning(query.columns, context, isOutermostQuery)
    }
}
