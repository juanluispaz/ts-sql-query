import type { DatabaseType } from './QueryRunner.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { QueryContext } from './QueryContext.js'
import { libraryQueryContextOf } from './QueryContextImpl.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'
import { fitsInPostgreSqlIdentifier } from './postgreSql/postgreSqlIdentifiers.js'
import { keptByMySqlMariaDBAsAlias } from './mySqlMariaDB/mySqlMariaDBIdentifiers.js'

function unsupportedName(name: string, why: string): TsSqlProcessingError {
    return new TsSqlProcessingError(
        { reason: 'UNSUPPORTED_RESULT_COLUMN_NAME', name },
        'Unsupported name of a column of the result: ' + valueForMessage(name) + '. ' + why + ', so the row would have the column under another key',
    )
}

/**
 * Adds the column of SQL written by hand to the context, with the type given as its original and requested type, and
 * returns its alias quoted the way the database quotes a name, with the closing quote doubled inside, as a query runner
 * does in addResultColumn (see README.md, "The columns of SQL written by hand")
 */
export function addResultColumnOf(database: DatabaseType, name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
    let alias: string
    switch (database) {
        case 'mariaDB':
        case 'mySql':
            if (!keptByMySqlMariaDBAsAlias(name)) {
                throw unsupportedName(name, 'MariaDB and MySQL remove the spaces at the beginning of an alias')
            }
            alias = '`' + name.replaceAll('`', '``') + '`'
            break
        case 'postgreSql':
            if (!fitsInPostgreSqlIdentifier(name)) {
                throw unsupportedName(name, 'PostgreSQL keeps only the first 63 bytes of an alias')
            }
            alias = '"' + name.replaceAll('"', '""') + '"'
            break
        case 'oracle':
        case 'sqlite':
            alias = '"' + name.replaceAll('"', '""') + '"'
            break
        case 'sqlServer':
            alias = '[' + name.replaceAll(']', ']]') + ']'
            break
        default:
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unknown database ' + valueForMessage(database))
    }
    if (type !== undefined) {
        const libraryContext = libraryQueryContextOf(context)
        if (libraryContext) {
            const typeClass = dataTypeClassFrom(type)
            libraryContext.addResultColumn({ name, path: name, originalType: typeClass, requestedType: typeClass })
        }
    }
    return alias
}
