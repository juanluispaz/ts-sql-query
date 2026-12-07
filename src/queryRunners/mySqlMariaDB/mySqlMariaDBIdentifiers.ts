// The spaces MariaDB and MySQL remove at the beginning of an alias, with a warning (1466; measured on MySQL 26.10 and
// MariaDB 13), making a name of only spaces empty (1474)
const leadingSpace = /^[ \t\n\v\f\r]/

/** Whether MariaDB and MySQL keep the name as the alias of a column: they remove the spaces at its beginning */
export function keptByMySqlMariaDBAsAlias(name: string): boolean {
    return !leadingSpace.test(name)
}
