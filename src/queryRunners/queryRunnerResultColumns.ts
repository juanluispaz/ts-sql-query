import type { DatabaseType } from './QueryRunner.js'
import type { DataTypeClass } from '../typeSystem/dataTypeClass.js'
import type { DataTypeName } from '../typeSystem/dataTypeNames.js'
import type { QueryContext } from './QueryContext.js'
import { libraryQueryContextOf } from './QueryContextImpl.js'
import { dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { valueForMessage } from '../errors/valueForMessage.js'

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
            alias = '`' + name.replaceAll('`', '``') + '`'
            break
        case 'oracle':
        case 'postgreSql':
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
