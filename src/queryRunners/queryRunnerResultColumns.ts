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
 * Gives its name to the next column of the result in the context and returns its alias, as a query runner does in
 * addResultColumn: a column the library declared before, or one of SQL written by hand, with the type given as its
 * original and requested type. The alias is the one the library writes when the context knows the connection,
 * otherwise the name quoted the way the database quotes one, with the closing quote doubled inside (see README.md,
 * "The columns of the result")
 */
export function addResultColumnOf(database: DatabaseType, name: string, type: DataTypeName | DataTypeClass | undefined, context: QueryContext): string {
    const quote = quoteOf(database)
    if (quote === '`' && !keptByMySqlMariaDBAsAlias(name)) {
        throw unsupportedName(name, 'MariaDB and MySQL remove the spaces at the beginning of an alias')
    }
    if (database === 'postgreSql' && !fitsInPostgreSqlIdentifier(name)) {
        throw unsupportedName(name, 'PostgreSQL keeps only the first 63 bytes of an alias')
    }
    const libraryContext = libraryQueryContextOf(context)
    const writer = libraryContext?.resultColumnAliasWriter
    const alias = writer ? writer._resultColumnAlias(name) : quotedName(quote, name)
    if (libraryContext) {
        libraryContext.addResultColumn(name, type === undefined ? undefined : dataTypeClassFrom(type))
    }
    return alias
}

/** The quote of a name the database keeps as it is: a backtick on MariaDB and MySQL, `[` on SQL Server, `"` elsewhere */
function quoteOf(database: DatabaseType): '`' | '[' | '"' {
    switch (database) {
        case 'mariaDB':
        case 'mySql':
            return '`'
        case 'sqlServer':
            return '['
        case 'oracle':
        case 'postgreSql':
        case 'sqlite':
            return '"'
        default:
            throw new TsSqlProcessingError({ reason: 'UNSUPPORTED_DATABASE', database }, 'Unknown database ' + valueForMessage(database))
    }
}

function quotedName(quote: '`' | '[' | '"', name: string): string {
    if (quote === '[') {
        return '[' + name.replaceAll(']', ']]') + ']'
    }
    return quote + name.replaceAll(quote, quote + quote) + quote
}
