// ts-sql-query/mariadb/mariadb: the query runners of MariaDB through the driver mariadb

export {
    type MariaDBQueryRunnerConfig,
    MariaDBQueryRunner,
} from '../../../queryRunners/mySqlMariaDB/MariaDBQueryRunner.js'

export {
    type MariaDBPoolQueryRunnerConfig,
    MariaDBPoolQueryRunner,
} from '../../../queryRunners/mySqlMariaDB/MariaDBPoolQueryRunner.js'
