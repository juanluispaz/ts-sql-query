// ts-sql-query/Connection: the path of version 1, kept to ease the move from version 1 to version 2. Each name says where
// it is imported from in version 2

export {
    /** @deprecated Import it from 'ts-sql-query' */
    type Connection,
    /** @deprecated Use Connection, imported from 'ts-sql-query' */
    type Connection as TyeSafeConnection,
    /** @deprecated Use Connection, imported from 'ts-sql-query' */
    type Connection as TyeUnsafeConnection,
} from '../v2/index.js'
