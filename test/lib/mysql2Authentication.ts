/**
 * What a connection of mysql2 to a MySQL engine of the tests adds to its options. The engines run without TLS, and
 * `caching_sha2_password` (the authentication of MySQL 8.0 and later) then needs the public key of the server while
 * its cache of credentials is cold, which mysql2 asks for only when allowed: by default before 3.26, only with this
 * option from 3.26 (PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED otherwise). The lockfiles aren't versioned, so the tests run with
 * the newest mysql2 the range of package.json gives, or with an older one already installed: it is spread into the
 * options, so the types of a mysql2 before 3.26, which don't have it, still compile (that mysql2 prints that it ignores it).
 */
export const mysql2Authentication: { readonly allowPublicKeyRetrieval: true } = { allowPublicKeyRetrieval: true }
