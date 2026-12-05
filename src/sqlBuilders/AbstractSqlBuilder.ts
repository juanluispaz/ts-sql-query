import type { SqlBuildContext } from '../internal/SqlBuildContext.js'
import type { SqlBuilder, DeleteData, InsertData, UpdateData, SelectData, QueryColumns, FlatQueryColumns } from './SqlBuilder.js'
import { flattenQueryColumns } from './queryColumns.js'
import type { AnyTableOrView, ITable } from '../utils/ITableOrView.js'
import { __registerRequiredColumn, __registerTableOrView } from '../utils/queryDataDiscovery.js'
import { type DBColumn, __getColumnOfObject } from '../utils/Column.js'
import { __columnPathsOf } from '../utils/columnPaths.js'
import type { DataTypeClass } from '../TypeAdapter.js'
import { __createSequence, __typeClassOf, __isColumn, __asDBColumnValueSource } from '../typeSystem/valueSourceFactory.js'
import { TsSqlProcessingError } from '../TsSqlError.js'
import { __getValueSourceOfObject } from '../typeSystem/valueSource.js'
import type { ValueSource } from '../typeSystem/base.js'
import type { BooleanType } from '../typeSystem/logical.js'
import type { EqualableType } from '../typeSystem/equalable.js'
import { __classOf, __adaptedTypeClassOf } from '../nodes/adaptedTypeClass.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { AbstractSelectSqlBuilder } from './AbstractSelectSqlBuilder.js'

export class AbstractSqlBuilder extends AbstractSelectSqlBuilder implements SqlBuilder {
    _buildInsertMultiple(query: InsertData, context: SqlBuildContext): string {
        const multiple = query.__multiple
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

        const table = query.__table
        this._setSafeTableOrView(context, table)

        let insertQuery = this._buildInsertStart(query, context)

        const shape = query.__shape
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
                const column = __getColumnOfObject(table, columnName)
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
        for (let columnName in usedColumns) {
            const column = __getColumnOfObject(table, columnName)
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

            for (let columnName in usedColumns) {
                const column = __getColumnOfObject(table, columnName)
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
                const nodeColumn = __asDBColumnValueSource(column)
                const sequenceName = nodeColumn.__sequenceName
                if (!(setPropertyName in sets) && sequenceName) {
                    values += this._nextSequenceValue(context, sequenceName, __classOf(nodeColumn))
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

        const table = query.__table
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

        this._setSafeTableOrView(context, query.__table)

        let insertQuery = this._buildInsertStart(query, context)
        insertQuery += this._buildInsertColumnsAndValues(query, query.__sets, undefined, this._columnsOfInsertShape(query), context)
        insertQuery += this._buildInsertEnd(query, context)

        this._setSafeTableOrView(context, oldSafeTableOrView)
        context.fakeNamesOf = oldFakeNameOf
        this._resetRootQuery(query, context)
        return insertQuery
    }
    /** The start of an insert, up to the name of its table: the customization before the query, its with and `insert … into <table>` */
    _buildInsertStart(query: InsertData, context: SqlBuildContext): string {
        const customization = query.__customization
        let insertQuery = ''
        if (customization && customization.beforeQuery) {
            insertQuery += this._appendRawFragment(customization.beforeQuery, context) + ' '
        }
        if (this._useInsertSupportWith()) {
            insertQuery += this._buildWith(query, context)
        }
        return insertQuery + this._buildInsertInto(query, context)
    }
    /** `insert … into <table>`, with the customization after the keyword and what the on conflict writes before `into` */
    _buildInsertInto(query: InsertData, context: SqlBuildContext): string {
        const customization = query.__customization
        let insertQuery = 'insert '
        if (customization && customization.afterInsertKeyword) {
            insertQuery += this._appendRawFragment(customization.afterInsertKeyword, context) + ' '
        }
        insertQuery += this._buildInsertOnConflictBeforeInto(query, context)
        insertQuery += 'into '
        insertQuery += this._appendTableOrViewName(query.__table, context)
        return insertQuery
    }
    /** The end of an insert, after its values: what the on conflict writes there, the returning and the customization after the query */
    _buildInsertEnd(query: InsertData, context: SqlBuildContext): string {
        const customization = query.__customization
        let insertQuery = this._buildInsertOnConflictBeforeReturning(query, context)
        insertQuery += this._buildInsertReturning(query, context)
        if (customization && customization.afterQuery) {
            insertQuery += ' ' + this._appendRawFragment(customization.afterQuery, context)
        }
        return insertQuery
    }
    /** The columns a shape of the insert names, or undefined without shape */
    _columnsOfInsertShape(query: InsertData): { [columnName: string] : boolean } | undefined {
        const shape = query.__shape
        if (!shape) {
            return undefined
        }
        const columnsInShape: { [columnName: string] : boolean } = {}
        for (let property in shape) {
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
    _appendInsertSequenceColumns(table: ITable<any>, setColumns: { [columnName: string]: unknown } | undefined, nextValues: boolean, context: SqlBuildContext): string {
        let result = ''
        const columnPaths = __columnPathsOf(table)
        for (let i = 0, length = columnPaths.length; i < length; i++) {
            const columnName = columnPaths[i]!
            if (setColumns && columnName in setColumns) {
                continue
            }
            const column = __getColumnOfObject(table, columnName)
            if (!column) {
                continue
            }
            const nodeColumn = __asDBColumnValueSource(column)
            const sequenceName = nodeColumn.__sequenceName
            if (!sequenceName) {
                continue
            }

            if (result) {
                result += ', '
            }
            if (nextValues) {
                result += this._nextSequenceValue(context, sequenceName, __classOf(nodeColumn))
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
    _buildInsertColumnsAndValues(query: InsertData, sets: { [property: string]: any }, rowIndex: number | undefined, columnsInShape: { [columnName: string] : boolean } | undefined, context: SqlBuildContext): string {
        const table = query.__table
        const shape = query.__shape
        const setColumns = columnsInShape || sets
        const properties = Object.getOwnPropertyNames(shape || sets)
        let columns = this._appendInsertSequenceColumns(table, setColumns, false, context)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = __getColumnOfObject(table, shape ? shape[property]! : property)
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
            const column = __getColumnOfObject(table, shape ? shape[property]! : property)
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
        const from = query.__from
        if (!from) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'expecting insert from select' }, 'Expected an insert from a subquery')
        }

        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        const table = query.__table
        const selectColumns = from.__columns

        this._setSafeTableOrView(context, table)

        // The sequences are added to the columns of the select while the insert is built, and taken out after
        const addedColumns: string[] = []
        try {
            let insertQuery = this._buildInsertStart(query, context)

            const columnsForInsert: { [name: string]: DBColumn | undefined } = {}

            let columns = ''
            const flatSelectColumns: FlatQueryColumns = {}
            flattenQueryColumns(selectColumns, flatSelectColumns, '')
            const columnNames = __columnPathsOf(table)
            for (let i = 0, length = columnNames.length; i < length; i++) {
                const columnName = columnNames[i]!
                if (columnName in flatSelectColumns) {
                    continue
                }
                const column = __getColumnOfObject(table, columnName)
                if (!column) {
                    continue
                }
                const nodeColumn = __asDBColumnValueSource(column)
                if (!nodeColumn.__sequenceName) {
                    continue
                }

                addedColumns.push(columnName)
                columnsForInsert[columnName] = column
                const sequenceValue = __createSequence('_nextSequenceValue', nodeColumn.__sequenceName, __adaptedTypeClassOf(__typeClassOf(nodeColumn), nodeColumn.__typeAdapter), 'required')
                selectColumns[columnName] = sequenceValue
                flatSelectColumns[columnName] = sequenceValue
            }
            const properties = Object.getOwnPropertyNames(flatSelectColumns)
            for (let i = 0, length = properties.length; i < length; i++) {
                if (columns) {
                    columns += ', '
                }

                const property = properties[i]!
                const column = __getColumnOfObject(table, property)
                if (column) {
                    columns += this._appendRawColumnName(column, context)
                    columnsForInsert[property] = column
                } else {
                    throw new TsSqlProcessingError({ reason: 'COLUMN_FOR_INSERT_COMING_FROM_SUBQUERY_NOT_IN_TABLE', column: property }, 'Unable to find the column "' + property + ' in the table "' + this._getTableOrViewVisibleName(table) +'". The column is not included in the table definition')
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
    _buildInsertOutput(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    _buildInsertReturning(query: InsertData, context: SqlBuildContext): string {
        const idColumn = query.__idColumn
        if (idColumn) {
            this._setContainsInsertReturningClause(context, true)
            return ' returning ' + this._appendSql(idColumn, context, false)
        }


        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        const result = this._buildQueryReturning(query.__columns, context, isOutermostQuery)
        this._setContainsInsertReturningClause(context, !!result)
        return result
    }
    _buildQueryReturning(queryColumns: QueryColumns | undefined, context: SqlBuildContext, isOutermostQuery: boolean): string {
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
        for (const property in columns) {
            if (requireComma) {
                result += ', '
            }
            const columnSql = this._appendColumnValue(columns[property]!, context, isOutermostQuery)
            result += isOutermostQuery ? this._appendResultColumnProjection(columns[property]!, columnSql, context) : columnSql
            if (property) {
                result += ' as ' + this._appendColumnAlias(property, context)
            }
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
    _buildInsertSelectSource(_query: InsertData, from: SelectData, _columns: string, context: SqlBuildContext, columnsForInsert: { [name: string]: DBColumn | undefined }): string {
        return this._buildSelectWithColumnsInfo(from, context, columnsForInsert, false)
    }
    _buildInsertOnConflictBeforeInto(_query: InsertData, _context: SqlBuildContext): string {
        return ''
    }
    /** Writes no SQL and pushes no params: it is asked before the clause is written */
    _resolveInsertOnConflictUpdateSetColumns(query: InsertData): Array<{ property: string, column: DBColumn, value: any }> {
        const result: Array<{ property: string, column: DBColumn, value: any }> = []
        const table = query.__table
        const shape = query.__onConflictUpdateShape
        const sets = query.__onConflictUpdateSets
        if (!sets) {
            return result
        }
        const properties = Object.getOwnPropertyNames(shape || sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            const column = __getColumnOfObject(table, shape ? shape[property]! : property)
            if (!column || (shape && !(property in sets))) {
                continue
            }
            result.push({ property, column, value: sets[property] })
        }
        return result
    }
    _isInsertOnConflictUpdateSetEmpty(query: InsertData): boolean {
        if (!query.__onConflictUpdateSets) {
            return false
        }
        return this._resolveInsertOnConflictUpdateSetColumns(query).length <= 0
    }
    _buildInsertOnConflictUpdateSetColumns(query: InsertData, context: SqlBuildContext): string {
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
    _buildInsertOnConflictBeforeReturning(query: InsertData, context: SqlBuildContext): string {
        if (!query.__onConflictDoNothing && !query.__onConflictUpdateSets) {
            return ''
        }

        let result = ' on conflict'

        const onConflictOnColumns = query.__onConflictOnColumns
        if (onConflictOnColumns) {
            result += ' ('
            for (let i = 0, length = onConflictOnColumns.length; i < length; i++) {
                if (i > 0) {
                    result += ', '
                }
                const column = onConflictOnColumns[i]!
                result += this._appendSql(column, context, false)
            }
            result += ')'
            const where = query.__onConflictOnColumnsWhere
            if (where) {
                result += ' where '
                result += this._appendCondition(where, context)
            }
        }

        const constraint = query.__onConflictOnConstraint
        if (constraint) {
            // The conflict target is a constraint **name** — a SQL identifier, not
            // a scalar value. Binding it as a parameter (`$N`) is rejected by the
            // server (`ERROR: syntax error at or near "$N"` on PostgreSQL). We
            // emit the raw fragment verbatim; the API only accepts `RawFragment`
            // for this argument precisely because the caller has to assemble it
            // from database introspection rather than from a runtime value.
            result += ' on constraint '
            result += this._appendRawFragment(constraint, context)
        }

        if (query.__onConflictDoNothing) {
            result += ' do nothing'
        }

        const oldSafeTableOrView = context.safeTableOrView
        this._setSafeTableOrView(context, undefined)
        const columns = this._buildInsertOnConflictUpdateSetColumns(query, context)
        if (query.__onConflictUpdateSets) {
            if (!columns) {
                // See README.md, "Insert"
                result += ' do nothing'
            } else {
                result += ' do update set ' + columns
                const where = query.__onConflictUpdateWhere
                if (where) {
                    result += ' where '
                    result += this._appendCondition(where, context)
                }
            }
        }

        this._setSafeTableOrView(context, oldSafeTableOrView)
        return result
    }
    _nextSequenceValue( _context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass) {
        return "nextval('" + sequenceName + "')"
    }
    _currentSequenceValue(_context: SqlBuildContext, sequenceName: string, _typeClass: DataTypeClass): string {
        return "currval('" + sequenceName + "')"
    }
    _buildUpdate(query: UpdateData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldSafeTableOrView = context.safeTableOrView
        const oldFakeNameOf = context.fakeNamesOf

        const table = query.__table
        const sets = query.__sets
        const customization = query.__customization

        if (query.__froms || query.__joins) {
            this._setSafeTableOrView(context, undefined)
        } else {
            this._setSafeTableOrView(context, table)
        }

        const oldValues = query.__oldValues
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
        if (this._useUpdateOldValueInFrom() && query.__oldValues) {
            context.forceAliasFor = query.__table
            context.forceAliasAs = this._updateNewAlias()
        }
        updateQuery += this._appendTableOrViewName(table, context)
        updateQuery += this._buildAfterUpdateTable(query, context)

        const shape = query.__shape
        let columns = ''
        let updatePrimaryKey = false
        // A dialect can write the assignments in another order (MySQL and MariaDB); undefined keeps the given one
        const orderedProperties = this._updateSetPropertiesInOrder(query, context)
        const properties = orderedProperties || Object.getOwnPropertyNames(shape || sets)
        for (let i = 0, length = properties.length; i < length; i++) {
            const property = properties[i]!
            let column
            if (shape) {
                const shapePropertyValue = shape[property]!
                if (typeof shapePropertyValue === 'string') {
                    column = __getColumnOfObject(table, shapePropertyValue)
                    if (!column) {
                        throw new TsSqlProcessingError({ reason: 'MAPPED_SHAPED_COLUMN_NOT_IN_TABLE', shapeProperty: property, mappedTo: shapePropertyValue }, 'Unable to find the column "' + shapePropertyValue + '" in the table indicated in the provided shape property "' + property + '"')
                    }
                } else {
                    column = shapePropertyValue
                }
                if (!__isColumn(column) || !(property in sets)) {
                    continue
                }
            } else {
                column = __getColumnOfObject(table, property)
                if (!column) {
                    continue
                }
            }

            const nodeColumn = __asDBColumnValueSource(column)
            updatePrimaryKey = updatePrimaryKey || nodeColumn.__isPrimaryKey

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

        if (oldValues && this._useUpdateOldValueInFrom()) {
            let where: ValueSource<any, BooleanType, any> | undefined
            const properties = __columnPathsOf(table)
            for (let i = 0, length = properties.length; i < length; i++) {
                const property = properties[i]!
                const column = __getColumnOfObject(table, property)
                if (!column) {
                    continue
                }
                const nodeColumn = __asDBColumnValueSource(column)
                if (!nodeColumn.__isPrimaryKey) {
                    continue
                }
                const oldColumn = __getValueSourceOfObject(oldValues, property)
                if (!oldColumn) {
                    throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'incomplete old value query' }, 'The column ' + property + ' is missing from the old values table')
                }
                const condition = (column as unknown as ValueSource<any, EqualableType<any, any>, any>).equals(oldColumn)
                if (where) {
                    where = where.and(condition)
                } else {
                    where = condition
                }
            }
            if (!where) {
                throw new TsSqlProcessingError({ reason: 'NO_PRIMARY_KEY_FOUND' }, 'No primary key found')
            }

            const oldForceAliasFor = context.forceAliasFor
            const oldForceAliasAs = context.forceAliasAs

            context.forceAliasFor = table
            context.forceAliasAs = this._updateNewAlias()
            const whereCondition = this._appendCondition(where, context)
            if (whereCondition) {
                updateQuery += ' where ' + whereCondition
            } else if (!query.__allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where generated for link with the update old values')
            }
            context.forceAliasFor = oldForceAliasFor
            context.forceAliasAs = oldForceAliasAs
        } else if (query.__where) {
            const whereCondition = this._appendCondition(query.__where, context)
            if (whereCondition) {
                updateQuery += ' where ' + whereCondition
            } else if (!query.__allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
            }
        } else if (!query.__allowNoWhere) {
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
     * The properties of the set (or of the shape) of an update in the order they are written, or undefined to write them
     * in the order given. Every database but MySQL and MariaDB computes all of them with the row as it was before the
     * update, so the order doesn't matter
     */
    _updateSetPropertiesInOrder(_query: UpdateData, _context: SqlBuildContext): string[] | undefined {
        return undefined
    }
    _extractAdditionalRequiredTablesForUpdate(query: UpdateData, _context: SqlBuildContext): Set<AnyTableOrView> | undefined {
        if (!this._useUpdateOldValueInFrom() || !query.__oldValues) {
            return undefined
        }
        const froms = query.__froms
        const joins = query.__joins
        if ((!froms || froms.length <= 0) && (!joins || joins.length <= 0)) {
            return undefined
        }

        const result = new Set<AnyTableOrView>()

        const sets = query.__sets
        for (let property in sets) {
            __registerTableOrView(sets[property], this, result)
        }

        const columns = query.__columns
        if (columns) {
            // Flatten first so a table referenced only through a nested
            // projection sub-object is still discovered (see the matching
            // flatten in `_extractAdditionalRequiredColumnsForUpdate`).
            const flatColumns: FlatQueryColumns = {}
            flattenQueryColumns(columns, flatColumns, '')
            for (let property in flatColumns) {
                __registerTableOrView(flatColumns[property], this, result)
            }
        }

        result.delete(query.__table)
        result.delete(query.__oldValues)
        if (result.size <= 0) {
            return undefined
        }
        return result
    }
    _extractAdditionalRequiredColumnsForUpdate(query: UpdateData, requiredTables: Set<AnyTableOrView> | undefined, _context: SqlBuildContext): Set<DBColumn> | undefined {
        if (!requiredTables) {
            return undefined
        }

        const result = new Set<DBColumn>()

        const sets = query.__sets
        for (let property in sets) {
            __registerRequiredColumn(sets[property], this, result, requiredTables)
        }

        const columns = query.__columns
        if (columns) {
            // Flatten first: a joined-in column folded into a nested projection
            // sub-object must still be pre-projected into the synthetic `_old_`
            // subquery, mirroring how `_buildQueryReturning` flattens the same
            // columns before emitting the RETURNING clause.
            const flatColumns: FlatQueryColumns = {}
            flattenQueryColumns(columns, flatColumns, '')
            for (let property in flatColumns) {
                __registerRequiredColumn(flatColumns[property], this, result, requiredTables)
            }
        }

        if (result.size <= 0) {
            return undefined
        }
        return result
    }
    _updateNewAlias(): string {
        return '_new_'
    }
    _useUpdateOldValueInFrom(): boolean {
        return true
    }
    _appendColumnNameForUpdate(column: DBColumn, _context: SqlBuildContext) {
        const nodeColumn = __asDBColumnValueSource(column)
        return this._escapedColumnName(nodeColumn)
    }
    _appendUpdateOldValueForUpdate(query: UpdateData, updatePrimaryKey: boolean, _requiredTables: Set<AnyTableOrView> | undefined, _context: SqlBuildContext) {
        const oldValues = query.__oldValues
        if (!oldValues) {
            return ''
        }
        const oldValuesRoot = __asTableOrViewRoot(oldValues)
        if (!oldValuesRoot.__as) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'incomplete old value query' }, 'No alias found for the old values to define the locking strategy')
        }
        let result
        if (updatePrimaryKey) {
            result = ' for update of ' + this._escape(oldValuesRoot.__as, true)
        } else {
            result = ' for no key update of ' + this._escape(oldValuesRoot.__as, true)
        }
        return result
    }
    _buildAfterUpdateTable(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    _buildUpdateFrom(query: UpdateData, updatePrimaryKey: boolean, requiredTables: Set<AnyTableOrView> | undefined, requiredColumns: Set<DBColumn> | undefined, context: SqlBuildContext): string {
        if (!this._useUpdateOldValueInFrom()) {
            const from = this._buildFromJoins(query.__froms, query.__joins, undefined, context)
            if (from) {
                return ' from ' + from
            }
            return ''
        }
        const oldValues = query.__oldValues
        if (!oldValues) {
            const from = this._buildFromJoins(query.__froms, query.__joins, undefined, context)
            if (from) {
                return ' from ' + from
            }
            return ''
        }

        let from = ' from '

        const oldValuesRoot = __asTableOrViewRoot(oldValues)
        if (!oldValuesRoot.__as) {
            throw new TsSqlProcessingError({ reason: 'INTERNAL', internalErrorType: 'incomplete old value query' }, 'No alias found for the old values')
        }

        const oldForceAliasFor = context.forceAliasFor
        const oldForceAliasAs = context.forceAliasAs
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined

        context.forceAliasFor = query.__table
        context.forceAliasAs = oldValuesRoot.__as

        from += '(select ' + this._escape(oldValuesRoot.__as, true) + '.*'

        if (requiredColumns) {
            const additionalColumns = Array.from(requiredColumns).sort((c1, c2) => {
                const c1Private = __asDBColumnValueSource(c1)
                const c2Private = __asDBColumnValueSource(c2)
                const t1 = c1Private.__tableOrView
                const t2 = c2Private.__tableOrView
                const t1Private = __asTableOrViewRoot(t1)
                const t1Name = t1Private.__as || this._tableOrViewName(t1Private, context)
                const t2Private = __asTableOrViewRoot(t2)
                const t2Name = t2Private.__as || this._tableOrViewName(t2Private, context)

                if (t1Name > t2Name) {
                    return 1;
                }
                if (t1Name < t2Name) {
                    return -1;
                }
                if (c1Private.__name > c2Private.__name) {
                    return 1;
                }
                if (c1Private.__name < c2Private.__name) {
                    return -1;
                }
                return 0;
            })

            for (let i = 0, length = additionalColumns.length; i < length; i++) {
                const column = additionalColumns[i]!
                from += ', '
                from += this._appendSql(column, context, false)
                from += ' as '

                const nodeColumn = __asDBColumnValueSource(column)
                const tableRoot = __asTableOrViewRoot(nodeColumn.__tableOrView)
                if (tableRoot.__as) {
                    from += this._escape(this._identifierWithoutQuotes(tableRoot.__as + '__' + nodeColumn.__name), true)
                } else {
                    from += this._escape(this._identifierWithoutQuotes(this._tableOrViewName(tableRoot, context) + '__' + nodeColumn.__name), true)
                }
            }
        }

        from += ' from '
        from += this._appendTableOrViewName(oldValues, context)

        const innerFrom = this._buildFromJoins(query.__froms, query.__joins, undefined, context)
        if (innerFrom) {
            from = from + ', ' + innerFrom
        }

        if (query.__where) {
            const whereCondition = this._appendCondition(query.__where, context)
            if (whereCondition) {
                from += ' where ' + whereCondition
            } else if (!query.__allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
            }
        } else if (!query.__allowNoWhere) {
            throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the update operation')
        }

        from += this._appendUpdateOldValueForUpdate(query, updatePrimaryKey, requiredTables, context)
        from += ')'

        if (this._supportTableAliasWithAs()) {
            from += ' as '
        } else {
            from += ' '
        }

        from += this._escape(oldValuesRoot.__as, true)

        context.forceAliasFor = oldForceAliasFor
        context.forceAliasAs = oldForceAliasAs
        context.fakeNamesOf = oldFakeNameOf
        return from
    }
    _buildUpdateOutput(_query: UpdateData, _context: SqlBuildContext): string {
        return ''
    }
    _buildUpdateReturning(query: UpdateData, context: SqlBuildContext): string {
        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        return this._buildQueryReturning(query.__columns, context, isOutermostQuery)
    }
    _buildDelete(query: DeleteData, context: SqlBuildContext): string {
        this._ensureRootQuery(query, context)
        const oldFakeNameOf = context.fakeNamesOf
        context.fakeNamesOf = undefined
        const oldSafeTableOrView = context.safeTableOrView

        const table = query.__table
        const customization = query.__customization

        if (query.__using || query.__joins) {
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

        if (query.__where) {
            const whereCondition = this._appendCondition(query.__where, context)
            if (whereCondition) {
                deleteQuery += ' where ' + whereCondition
            } else if (!query.__allowNoWhere) {
                throw new TsSqlProcessingError({ reason: 'MISSING_WHERE' }, 'No where defined for the delete operation')
            }
        } else if (!query.__allowNoWhere) {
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
    _buildDeleteUsing(query: DeleteData, context: SqlBuildContext): string {
        const result = this._buildFromJoins(query.__using, query.__joins, undefined, context)
        if (result) {
            return ' using ' + result
        }
        return ''
    }
    _buildDeleteOutput(_query: DeleteData, _context: SqlBuildContext): string {
        return ''
    }
    _buildDeleteReturning(query: DeleteData, context: SqlBuildContext): string {
        const isOutermostQuery = this._isCurrentRootQuery(query, context)
        return this._buildQueryReturning(query.__columns, context, isOutermostQuery)
    }
}
