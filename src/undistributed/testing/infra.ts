// The internal names the shared infrastructure of the tests (test/lib/**, test/*/lib/**, not a *.test.ts) needs and no
// path of the package exports. A test file imports from index.ts instead; a file of infrastructure doesn't re-export
// what it takes from here. Not a path of the package (src/undistributed is not distributed) and nothing of src/ imports
// it. tests:audit (rule non-public-api) checks who imports it and that each export says why it is here.

// The data types registered by name: test/runners/lib/params.ts resolves the name of a type as the SQL builder does,
// which needs the registry filled (the library fills it when a user starts from a connection or a table, which the
// runner tests don't build)
import '../../typeSystem/registerDataTypes.js'

// The key of the state of a library object: test/lib/queryIntrospection.ts reads the walks of a query (whether it is
// allowed, whether it has an aggregation, the pseudo-tables it discovers), which have no public API yet
export { impl } from '../../nodes/impl.js'

// The context of a query and of its parameters: the runner tests use a query runner alone, without a connection or a SQL
// builder that fills the context it reads, so test/lib/queryContextWithoutConnection.ts creates one with the
// configuration of no connection, which test/runners/lib and test/environments/lib fill as the SQL builder does and
// test/lib gives a test before its first query. Only the
// library makes a context, and the user has only the one of a connection
export { QueryContextImpl } from '../../queryRunners/QueryContextImpl.js'

// The class registered with a type name: test/runners/lib/params.ts gives the query runner the class of a type named
// as the SQL builder does, including the names a test registers with registerDataType; no public API reads the registry
export { registeredDataType } from '../../typeSystem/dataTypeRegistry.js'
